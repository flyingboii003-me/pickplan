"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  FileSpreadsheet,
  MapPin,
  Printer,
  Save,
  Warehouse,
  X,
} from "lucide-react";
import { usePickplan } from "@/components/pickplan/pickplan-provider";
import {
  Badge,
  Button,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "@/components/ui";
import { formatFirestoreErrorMessage } from "@/lib/firebase";
import { formatNumber } from "@/lib/format";
import {
  buildInboundPalletDraftLines,
  getInboundStatusLabel,
  type PutawayStockSyncSummary,
} from "@/modules/inbound";
import type { InboundGrPalletLine, InboundPlanRecord } from "@/types";
import { PutawayFormPrint } from "./putaway-form-print";
import {
  PutawayLocationModal,
  type WmsLocationOccupancy,
} from "./putaway-location-modal";
import { UnloadingSheetPrint } from "./unloading-sheet-print";

function getStatusBadgeVariant(
  status: InboundPlanRecord["status"],
): "secondary" | "info" | "success" {
  if (status === "putaway_completed") return "success";
  if (status === "gr_completed") return "info";
  return "secondary";
}

function formatUpp(value?: number): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 4,
  }).format(value);
}

interface SkuPutawaySummary {
  productNo: string;
  productName: string;
  upp?: number;
  totalQty: number;
  palletCount: number;
  assignedCount: number;
  lotSummary: string;
  locationSummary: string;
}

function PutawayPlanEditor({
  plan,
  wmsUppMap,
  suggestedLocations,
  wmsOccupiedByLocation,
  onSave,
  onClose,
  onPrint,
}: {
  plan: InboundPlanRecord;
  wmsUppMap: ReadonlyMap<string, number>;
  suggestedLocations: readonly string[];
  wmsOccupiedByLocation: ReadonlyMap<string, WmsLocationOccupancy>;
  onSave: (payload: {
    grLines: InboundGrPalletLine[];
    shift: string;
  }) => Promise<PutawayStockSyncSummary | null>;
  onClose: () => void;
  onPrint: (
    docType: "putaway" | "unloading",
    shift: string,
    lines: InboundGrPalletLine[],
  ) => void;
}) {
  const [shift, setShift] = useState(plan.shift);
  const [lines, setLines] = useState<InboundGrPalletLine[]>(() => {
    if (plan.grLines.length > 0) return plan.grLines.map((line) => ({ ...line }));
    return buildInboundPalletDraftLines(
      plan.rows.map((entry) => entry.data),
      wmsUppMap,
    );
  });
  const [modalScope, setModalScope] = useState<{
    productNo?: string;
    productName?: string;
    upp?: number;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const skuSummaries = useMemo<SkuPutawaySummary[]>(() => {
    const bySku = new Map<
      string,
      {
        productNo: string;
        productName: string;
        upp?: number;
        totalQty: number;
        palletCount: number;
        assignedCount: number;
        lots: Set<string>;
        locations: Set<string>;
      }
    >();

    for (const line of lines) {
      let item = bySku.get(line.productNo);
      if (!item) {
        item = {
          productNo: line.productNo,
          productName: line.productName,
          upp: line.upp,
          totalQty: 0,
          palletCount: 0,
          assignedCount: 0,
          lots: new Set(),
          locations: new Set(),
        };
        bySku.set(line.productNo, item);
      }
      item.totalQty += Number.isFinite(line.qty) ? line.qty : 0;
      item.palletCount += 1;
      if (line.lotNo.trim()) item.lots.add(line.lotNo.trim());
      if (line.locationNo.trim()) {
        item.assignedCount += 1;
        item.locations.add(line.locationNo.trim());
      }
    }

    return Array.from(bySku.values()).map((item) => ({
      productNo: item.productNo,
      productName: item.productName,
      upp: item.upp,
      totalQty: item.totalQty,
      palletCount: item.palletCount,
      assignedCount: item.assignedCount,
      lotSummary: [...item.lots].join(", ") || "—",
      locationSummary: [...item.locations].join(", ") || "Belum diisi",
    }));
  }, [lines]);

  const totalAssigned = useMemo(
    () => lines.filter((line) => line.locationNo.trim().length > 0).length,
    [lines],
  );

  function handleModalConfirm(updatedMap: Record<string, string>) {
    setLines((prev) =>
      prev.map((line) =>
        line.palletId in updatedMap
          ? { ...line, locationNo: updatedMap[line.palletId] }
          : line,
      ),
    );
    setFeedback({
      type: "success",
      text: "Lokasi putaway diperbarui. Klik Simpan Putaway untuk menyimpan ke Firebase.",
    });
  }

  async function handlePersist() {
    setFeedback(null);
    setIsSaving(true);
    try {
      const sync = await onSave({ grLines: lines, shift });
      const syncNote = sync?.hasStockChange
        ? ` Stock WMS diperbarui otomatis (${sync.addedQty > 0 ? `+${formatNumber(sync.addedQty)} krt` : ""}${sync.addedQty > 0 && sync.removedQty > 0 ? ", " : ""}${sync.removedQty > 0 ? `-${formatNumber(sync.removedQty)} krt` : ""}).`
        : " Stock WMS sudah sinkron.";
      setFeedback({
        type: "success",
        text: `Lokasi putaway RO ${plan.roNo} berhasil disimpan (${totalAssigned}/${lines.length} pallet terisi).${syncNote}`,
      });
    } catch (error) {
      setFeedback({
        type: "error",
        text: formatFirestoreErrorMessage(
          error,
          "Gagal menyimpan lokasi Putaway ke Firebase.",
        ),
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <Card>
        <CardHeader className="gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="font-mono text-base">{plan.roNo}</CardTitle>
              <Badge variant={getStatusBadgeVariant(plan.status)}>
                {getInboundStatusLabel(plan.status)}
              </Badge>
            </div>
            <CardDescription>
              {plan.customerName || "—"} · Progres lokasi:{" "}
              <strong className="text-foreground">
                {totalAssigned}/{lines.length} pallet
              </strong>
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onPrint("unloading", shift, lines)}
            >
              <Printer className="h-3.5 w-3.5" />
              Print Unloading Sheet
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onPrint("putaway", shift, lines)}
            >
              <Printer className="h-3.5 w-3.5" />
              Print Putaway Form
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              disabled={isSaving}
            >
              <X className="h-3.5 w-3.5" />
              Tutup
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-5">
          {plan.status === "planned" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-xs text-foreground">
              <span>
                RO ini belum menyelesaikan tahap GR (Goods Received). Anda tetap
                bisa menyiapkan lokasi putaway berdasarkan split UPP, atau
                selesaikan detail lot di menu GR terlebih dahulu.
              </span>
              <Link
                href="/inbound/gr"
                className={buttonVariants({
                  variant: "outline",
                  size: "sm",
                  className: "h-7 text-xs",
                })}
              >
                Buka Menu GR
              </Link>
            </div>
          )}

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="w-48 space-y-1">
              <label className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                Shift (ditampilkan di PDF)
              </label>
              <Input
                value={shift}
                onChange={(event) => setShift(event.target.value)}
                placeholder="Contoh: Shift 1"
                className="h-8 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalScope({})}
              >
                <MapPin className="h-3.5 w-3.5" />
                Isi Semua Pallet RO
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handlePersist}
                disabled={isSaving}
              >
                <Save className="h-3.5 w-3.5" />
                {isSaving ? "Menyimpan..." : "Simpan Putaway"}
              </Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-border">
            <div className="overflow-x-auto">
              <table className="data-table w-full border-collapse text-left text-xs">
                <thead className="border-b border-border bg-muted/60">
                  <tr>
                    <th className="w-10 px-3 py-2 text-center">No</th>
                    <th className="px-3 py-2">Product No</th>
                    <th className="px-3 py-2">Product Name</th>
                    <th className="px-3 py-2 text-right">UPP</th>
                    <th className="px-3 py-2 text-right">Total Qty</th>
                    <th className="px-3 py-2">Lot No</th>
                    <th className="px-3 py-2 text-center">Progres Pallet</th>
                    <th className="px-3 py-2">Lokasi Putaway</th>
                    <th className="px-3 py-2 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {skuSummaries.map((sku, index) => {
                    const isComplete =
                      sku.palletCount > 0 && sku.assignedCount === sku.palletCount;
                    return (
                      <tr key={sku.productNo} className="hover:bg-muted/30">
                        <td className="px-3 py-2.5 text-center font-mono text-2xs text-muted-foreground tabular-nums">
                          {index + 1}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono font-semibold text-foreground">
                          {sku.productNo}
                        </td>
                        <td className="px-3 py-2.5 text-foreground">
                          {sku.productName}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                          {formatUpp(sku.upp)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono font-semibold tabular-nums">
                          {formatNumber(sku.totalQty)}
                        </td>
                        <td className="max-w-[140px] truncate px-3 py-2.5 font-mono text-muted-foreground">
                          {sku.lotSummary}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-center">
                          <Badge variant={isComplete ? "success" : "secondary"}>
                            {sku.assignedCount} / {sku.palletCount} pallet
                          </Badge>
                        </td>
                        <td className="max-w-[200px] truncate px-3 py-2.5 font-mono text-xs text-muted-foreground">
                          {sku.locationSummary}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2.5 text-xs"
                            onClick={() =>
                              setModalScope({
                                productNo: sku.productNo,
                                productName: sku.productName,
                                upp: sku.upp,
                              })
                            }
                          >
                            <MapPin className="h-3.5 w-3.5" />
                            Isi Lokasi
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {feedback && (
            <p
              role={feedback.type === "error" ? "alert" : "status"}
              className={`rounded-md border px-3 py-2 text-xs font-medium ${
                feedback.type === "error"
                  ? "border-destructive/30 bg-destructive/10 text-destructive"
                  : "border-success/30 bg-success/10 text-success"
              }`}
            >
              {feedback.text}
            </p>
          )}
        </CardContent>
      </Card>

      {modalScope && (
        <PutawayLocationModal
          roNo={plan.roNo}
          customerName={plan.customerName}
          productNoFilter={modalScope.productNo}
          productName={modalScope.productName}
          upp={modalScope.upp}
          lines={lines}
          suggestedLocations={suggestedLocations}
          wmsOccupiedByLocation={wmsOccupiedByLocation}
          onClose={() => setModalScope(null)}
          onConfirm={handleModalConfirm}
        />
      )}
    </>
  );
}

export function PutawayWorkspace() {
  const {
    inboundPlans,
    masterLocations,
    wmsRows,
    wmsUppMap,
    hasHydratedWorkspace,
    saveInboundPutaway,
  } = usePickplan();
  const [selectedId, setSelectedId] = useState<string>("");
  const [successAlert, setSuccessAlert] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const [printState, setPrintState] = useState<{
    docType: "putaway" | "unloading";
    plan: InboundPlanRecord;
  } | null>(null);

  useEffect(() => {
    if (!successAlert) return;
    const timer = window.setTimeout(() => setSuccessAlert(null), 6500);
    return () => window.clearTimeout(timer);
  }, [successAlert]);

  const sortedPlans = useMemo(() => {
    const rank = (status: InboundPlanRecord["status"]) => {
      if (status === "gr_completed") return 0;
      if (status === "putaway_completed") return 1;
      return 2;
    };
    return [...inboundPlans].sort((a, b) => rank(a.status) - rank(b.status));
  }, [inboundPlans]);

  const suggestedLocations = useMemo(() => {
    const set = new Set<string>();
    for (const loc of masterLocations) {
      const code = loc.locationNo.trim().toUpperCase();
      if (code) set.add(code);
    }
    for (const row of wmsRows) {
      const loc = row.data.locationNo.trim().toUpperCase();
      if (loc) set.add(loc);
    }
    return [...set].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
    );
  }, [masterLocations, wmsRows]);

  const wmsOccupiedByLocation = useMemo(() => {
    const map = new Map<string, { skus: Set<string>; totalQty: number }>();
    for (const row of wmsRows) {
      const loc = row.data.locationNo.trim().toUpperCase();
      if (!loc) continue;
      const qty =
        Number.isFinite(row.data.remainQty) && (row.data.remainQty ?? 0) > 0
          ? (row.data.remainQty as number)
          : Number.isFinite(row.data.availableQty) && row.data.availableQty > 0
            ? row.data.availableQty
            : 0;
      if (qty <= 0) continue;
      let entry = map.get(loc);
      if (!entry) {
        entry = { skus: new Set<string>(), totalQty: 0 };
        map.set(loc, entry);
      }
      const sku = row.data.productNo.trim();
      if (sku) entry.skus.add(sku);
      entry.totalQty += qty;
    }
    const result = new Map<string, WmsLocationOccupancy>();
    for (const [loc, entry] of map.entries()) {
      result.set(loc, {
        productNos: [...entry.skus],
        totalQty: entry.totalQty,
      });
    }
    return result;
  }, [wmsRows]);

  const activePlan = useMemo(() => {
    if (!selectedId) return null;
    return sortedPlans.find((plan) => plan.id === selectedId) ?? null;
  }, [sortedPlans, selectedId]);

  function triggerPrint(
    docType: "putaway" | "unloading",
    plan: InboundPlanRecord,
    shift: string,
    lines: InboundGrPalletLine[],
  ) {
    setPrintState({
      docType,
      plan: {
        ...plan,
        shift,
        grLines: lines,
      },
    });
    window.setTimeout(() => {
      window.print();
    }, 120);
  }

  return (
    <>
      <div className="space-y-6 print:hidden">
        {!hasHydratedWorkspace ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              Memuat data Putaway...
            </CardContent>
          </Card>
        ) : sortedPlans.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
              <FileSpreadsheet className="h-9 w-9 text-muted-foreground/70" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  Belum ada data Inbound untuk Putaway
                </p>
                <p className="text-xs text-muted-foreground">
                  Impor Plan Inbound terlebih dahulu di halaman Impor &amp;
                  Validasi lalu lakukan GR (Goods Received).
                </p>
              </div>
              <Link href="/" className={buttonVariants({ size: "sm" })}>
                Ke Impor &amp; Validasi
              </Link>
            </CardContent>
          </Card>
        ) : (
          <>
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Warehouse className="h-4 w-4 text-primary" />
                  Pilih Dokumen RO untuk Putaway
                </CardTitle>
                <CardDescription>
                  Dokumen dengan status GR Selesai ditampilkan paling atas agar
                  mudah diproses.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="data-table w-full border-collapse text-left text-xs">
                    <thead className="border-y border-border bg-muted/50">
                      <tr>
                        <th className="px-4 py-2.5">RO No</th>
                        <th className="px-4 py-2.5">Customer</th>
                        <th className="px-4 py-2.5 text-right">SKU</th>
                        <th className="px-4 py-2.5 text-right">Total Qty</th>
                        <th className="px-4 py-2.5 text-center">Progres Pallet</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {sortedPlans.map((plan) => {
                        const isActive = activePlan?.id === plan.id;
                        return (
                          <tr
                            key={plan.id}
                            onClick={() => setSelectedId(plan.id)}
                            className={`cursor-pointer transition-colors ${
                              isActive
                                ? "bg-primary/8"
                                : "hover:bg-muted/40"
                            }`}
                          >
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-foreground">
                              {plan.roNo}
                            </td>
                            <td className="px-4 py-2.5 text-foreground">
                              {plan.customerName || "—"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                              {plan.skuCount}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                              {formatNumber(plan.totalQty)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-center font-mono tabular-nums">
                              {plan.putawayPalletCount} / {plan.palletCount}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5">
                              <Badge variant={getStatusBadgeVariant(plan.status)}>
                                {getInboundStatusLabel(plan.status)}
                              </Badge>
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right">
                              <Button
                                type="button"
                                variant={isActive ? "default" : "outline"}
                                size="sm"
                                className="h-7 px-2.5 text-xs"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setSelectedId(plan.id);
                                }}
                              >
                                {isActive ? "Dipilih" : "Pilih"}
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            {activePlan && (
              <PutawayPlanEditor
                key={`${activePlan.id}-${activePlan.updatedAt}`}
                plan={activePlan}
                wmsUppMap={wmsUppMap}
                suggestedLocations={suggestedLocations}
                wmsOccupiedByLocation={wmsOccupiedByLocation}
                onSave={async (payload) => {
                  const sync = await saveInboundPutaway(activePlan.id, payload);
                  const assignedCount = payload.grLines.filter(
                    (line) => line.locationNo.trim().length > 0,
                  ).length;
                  const allDone =
                    payload.grLines.length > 0 &&
                    assignedCount === payload.grLines.length;
                  const stockNote = sync?.hasStockChange
                    ? ` Stock WMS otomatis diperbarui (${sync.addedQty > 0 ? `+${formatNumber(sync.addedQty)} krt` : ""}${sync.addedQty > 0 && sync.removedQty > 0 ? ", " : ""}${sync.removedQty > 0 ? `-${formatNumber(sync.removedQty)} krt` : ""}).`
                    : " Stock WMS sudah sinkron tanpa perubahan baru.";
                  setSuccessAlert({
                    title: allDone
                      ? "Putaway Selesai & Disimpan"
                      : "Lokasi Putaway Berhasil Disimpan",
                    message: `RO ${activePlan.roNo} (${assignedCount}/${payload.grLines.length} pallet terisi).${stockNote}`,
                  });
                  return sync;
                }}
                onClose={() => setSelectedId("")}
                onPrint={(docType, shift, lines) =>
                  triggerPrint(docType, activePlan, shift, lines)
                }
              />
            )}
          </>
        )}
      </div>

      {successAlert && (
        <div
          role="alert"
          className="fixed bottom-5 right-5 z-[80] flex max-w-sm items-start gap-3 rounded-xl border border-success/40 bg-card px-4 py-3.5 shadow-modal print:hidden"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-success/15 text-success">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-xs font-bold text-foreground">
              {successAlert.title}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {successAlert.message}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSuccessAlert(null)}
            aria-label="Tutup notifikasi"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {printState?.docType === "putaway" && (
        <PutawayFormPrint plan={printState.plan} wmsUppMap={wmsUppMap} />
      )}
      {printState?.docType === "unloading" && (
        <UnloadingSheetPrint plan={printState.plan} wmsUppMap={wmsUppMap} />
      )}
    </>
  );
}
