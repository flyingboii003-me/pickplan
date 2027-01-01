"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, MapPin, RotateCcw, Search, X } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { formatNumber, getLocationTypeLabel } from "@/lib/format";
import { parseLocationNo } from "@/modules/validation";
import type { InboundGrPalletLine } from "@/types";

interface PutawayLocationModalProps {
  roNo: string;
  customerName: string;
  productNoFilter?: string;
  productName?: string;
  upp?: number;
  lines: readonly InboundGrPalletLine[];
  suggestedLocations: readonly string[];
  onClose: () => void;
  onConfirm: (updatedLocationsByPalletId: Record<string, string>) => void;
}

function formatUpp(value?: number): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 4,
  }).format(value);
}

function ReadOnlyField({
  label,
  value,
  alignRight = false,
  mono = false,
  highlight = false,
  className = "",
}: {
  label: string;
  value: string;
  alignRight?: boolean;
  mono?: boolean;
  highlight?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <span className="w-28 shrink-0 text-xs font-medium text-muted-foreground">
        {label}
      </span>
      <div
        className={`flex h-8 min-w-0 flex-1 items-center rounded-md border px-2.5 text-xs ${
          highlight
            ? "border-primary/40 bg-primary/10 font-bold text-primary"
            : "border-border bg-muted/60 font-medium text-foreground"
        } ${alignRight ? "justify-end tabular-nums" : ""} ${mono ? "font-mono" : ""}`}
      >
        <span className="truncate">{value}</span>
      </div>
    </div>
  );
}

export function PutawayLocationModal({
  roNo,
  customerName,
  productNoFilter,
  productName,
  upp,
  lines,
  suggestedLocations,
  onClose,
  onConfirm,
}: PutawayLocationModalProps) {
  const scopedLines = useMemo(() => {
    if (!productNoFilter) return [...lines];
    return lines.filter((line) => line.productNo === productNoFilter);
  }, [lines, productNoFilter]);

  const [locationMap, setLocationMap] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const line of scopedLines) {
      initial[line.palletId] = line.locationNo;
    }
    return initial;
  });
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [lotFilterInput, setLotFilterInput] = useState("");
  const [palletFilterInput, setPalletFilterInput] = useState("");
  const [appliedLotFilter, setAppliedLotFilter] = useState("");
  const [appliedPalletFilter, setAppliedPalletFilter] = useState("");
  const [bulkLocation, setBulkLocation] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const filteredLines = useMemo(() => {
    const lotQuery = appliedLotFilter.trim().toLowerCase();
    const palletQuery = appliedPalletFilter.trim().toLowerCase();
    return scopedLines.filter((line) => {
      if (lotQuery && !line.lotNo.toLowerCase().includes(lotQuery)) {
        return false;
      }
      if (palletQuery && !line.palletNo.toLowerCase().includes(palletQuery)) {
        return false;
      }
      return true;
    });
  }, [scopedLines, appliedLotFilter, appliedPalletFilter]);

  const totalQty = useMemo(
    () => scopedLines.reduce((sum, line) => sum + (Number.isFinite(line.qty) ? line.qty : 0), 0),
    [scopedLines],
  );

  const filledCount = useMemo(
    () =>
      scopedLines.filter((line) => (locationMap[line.palletId] ?? "").trim().length > 0)
        .length,
    [scopedLines, locationMap],
  );

  const invalidCount = useMemo(() => {
    let count = 0;
    for (const line of scopedLines) {
      const value = (locationMap[line.palletId] ?? "").trim();
      if (value && !parseLocationNo(value)) {
        count += 1;
      }
    }
    return count;
  }, [scopedLines, locationMap]);

  const hasActiveFilter = Boolean(
    appliedLotFilter.trim() || appliedPalletFilter.trim(),
  );

  const allVisibleChecked =
    filteredLines.length > 0 &&
    filteredLines.every((line) => checkedIds.has(line.palletId));

  function handleApplySearch() {
    setAppliedLotFilter(lotFilterInput);
    setAppliedPalletFilter(palletFilterInput);
  }

  function handleClearSearch() {
    setLotFilterInput("");
    setPalletFilterInput("");
    setAppliedLotFilter("");
    setAppliedPalletFilter("");
  }

  function handleToggleLine(palletId: string) {
    setError(null);
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(palletId)) next.delete(palletId);
      else next.add(palletId);
      return next;
    });
  }

  function handleToggleAllVisible() {
    setError(null);
    if (allVisibleChecked) {
      setCheckedIds((prev) => {
        const next = new Set(prev);
        for (const line of filteredLines) next.delete(line.palletId);
        return next;
      });
      return;
    }
    setCheckedIds((prev) => {
      const next = new Set(prev);
      for (const line of filteredLines) next.add(line.palletId);
      return next;
    });
  }

  function handleLocationChange(palletId: string, rawValue: string) {
    setError(null);
    setLocationMap((prev) => ({
      ...prev,
      [palletId]: rawValue.toUpperCase(),
    }));
  }

  function handleApplyBulkLocation() {
    const cleaned = bulkLocation.trim().toUpperCase();
    if (!cleaned) {
      setError("Isi Location No terlebih dahulu sebelum menerapkan massal.");
      return;
    }
    if (checkedIds.size === 0) {
      setError("Centang minimal satu baris pallet untuk diisi lokasi massal.");
      return;
    }
    setError(null);
    setLocationMap((prev) => {
      const next = { ...prev };
      for (const palletId of checkedIds) {
        next[palletId] = cleaned;
      }
      return next;
    });
  }

  function handleSubmit() {
    const normalized: Record<string, string> = {};
    for (const line of scopedLines) {
      normalized[line.palletId] = (locationMap[line.palletId] ?? "").trim().toUpperCase();
    }
    onConfirm(normalized);
    onClose();
  }

  const datalistId = `putaway-loc-suggestions-${roNo}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-5 print:hidden"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="putaway-location-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-modal"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0 text-primary" />
            <h2
              id="putaway-location-title"
              className="truncate text-sm font-bold tracking-tight text-foreground sm:text-base"
            >
              Manual Putaway — Isi Lokasi Pallet
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="grid gap-2.5 rounded-lg border border-border bg-background p-3.5 lg:grid-cols-2 lg:gap-x-6">
            {productNoFilter ? (
              <div className="flex items-center gap-2 lg:col-span-2">
                <span className="w-28 shrink-0 text-xs font-medium text-muted-foreground">
                  Product No
                </span>
                <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,220px)_1fr]">
                  <div className="flex h-8 items-center rounded-md border border-border bg-muted/60 px-2.5 font-mono text-xs font-semibold text-foreground">
                    <span className="truncate">{productNoFilter}</span>
                  </div>
                  <div className="flex h-8 items-center rounded-md border border-border bg-muted/60 px-2.5 text-xs font-medium text-foreground">
                    <span className="truncate">{productName || "—"}</span>
                  </div>
                </div>
              </div>
            ) : (
              <ReadOnlyField
                label="Cakupan"
                value="Semua SKU pada RO ini"
                className="lg:col-span-2"
              />
            )}

            <ReadOnlyField label="RO No" value={roNo} mono />
            <ReadOnlyField label="Customer" value={customerName || "—"} />

            <ReadOnlyField
              label="SKU Unit Qty"
              value={formatUpp(upp)}
              alignRight
              mono
            />
            <ReadOnlyField
              label="Total Qty"
              value={`${formatNumber(totalQty)} krt`}
              alignRight
              mono
            />

            <div className="flex items-center gap-2">
              <label
                htmlFor="putaway-lot-filter"
                className="w-28 shrink-0 text-xs font-medium text-muted-foreground"
              >
                Lot No
              </label>
              <input
                id="putaway-lot-filter"
                type="text"
                value={lotFilterInput}
                onChange={(event) => setLotFilterInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    handleApplySearch();
                  }
                }}
                placeholder="Filter Lot No..."
                className="h-8 min-w-0 flex-1 rounded-md border border-input bg-card px-2.5 font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
              />
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="putaway-pallet-filter"
                className="w-28 shrink-0 text-xs font-medium text-muted-foreground"
              >
                Pallet No
              </label>
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <input
                  id="putaway-pallet-filter"
                  type="text"
                  value={palletFilterInput}
                  onChange={(event) => setPalletFilterInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      handleApplySearch();
                    }
                  }}
                  placeholder="Filter Pallet No..."
                  className="h-8 min-w-0 flex-1 rounded-md border border-input bg-card px-2.5 font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleApplySearch}
                  className="h-8 shrink-0 px-2.5 text-xs"
                >
                  <Search className="h-3.5 w-3.5" />
                  Cari
                </Button>
                {hasActiveFilter && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleClearSearch}
                    aria-label="Reset filter"
                    className="h-8 w-8 shrink-0 p-0 text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>

            <ReadOnlyField
              label="Lokasi Terisi"
              value={`${filledCount} / ${scopedLines.length} pallet`}
              alignRight
              mono
              highlight={filledCount === scopedLines.length && scopedLines.length > 0}
            />

            <div className="flex items-center gap-2">
              <label
                htmlFor="putaway-bulk-location"
                className="w-28 shrink-0 text-xs font-medium text-muted-foreground"
              >
                Isi Massal
              </label>
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <input
                  id="putaway-bulk-location"
                  type="text"
                  list={datalistId}
                  value={bulkLocation}
                  onChange={(event) =>
                    setBulkLocation(event.target.value.toUpperCase())
                  }
                  placeholder="Contoh: NK-01-01, STG-A-001"
                  className="h-8 min-w-0 flex-1 rounded-md border border-input bg-card px-2.5 font-mono text-xs text-foreground uppercase outline-none placeholder:normal-case placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleApplyBulkLocation}
                  className="h-8 shrink-0 px-2.5 text-xs"
                >
                  Terapkan
                </Button>
              </div>
            </div>

            {invalidCount > 0 && (
              <div className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground lg:col-span-2">
                <span>
                  Catatan: {invalidCount} lokasi tidak mengikuti pola standar rak
                  (contoh: <span className="font-mono">NK-01-01</span>,{" "}
                  <span className="font-mono">NL-02-03D</span>, atau{" "}
                  <span className="font-mono">STG-A-001</span>). Lokasi tetap bisa
                  disimpan bila diperlukan.
                </span>
              </div>
            )}
          </div>

          <datalist id={datalistId}>
            {suggestedLocations.map((loc) => (
              <option key={loc} value={loc} />
            ))}
          </datalist>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold text-primary">
                  Daftar Pallet Putaway
                </h3>
                <span className="text-2xs text-muted-foreground tabular-nums">
                  {filteredLines.length} baris pallet
                </span>
              </div>
              <span className="text-2xs text-muted-foreground tabular-nums">
                Dicentang:{" "}
                <strong className="text-primary">{checkedIds.size} pallet</strong>
              </span>
            </div>

            {filteredLines.length > 0 ? (
              <div className="overflow-hidden rounded-lg border border-border">
                <div className="max-h-[42vh] overflow-auto">
                  <table className="data-table w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-border bg-muted text-muted-foreground">
                      <tr>
                        <th className="w-9 px-2 py-2 text-center">No</th>
                        <th className="w-9 px-2 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={allVisibleChecked}
                            onChange={handleToggleAllVisible}
                            aria-label="Pilih semua baris pallet"
                            className="h-3.5 w-3.5 rounded"
                          />
                        </th>
                        <th className="px-2.5 py-2">Product No</th>
                        <th className="px-2.5 py-2">Product Name</th>
                        <th className="px-2.5 py-2 text-right">Qty</th>
                        <th className="px-2.5 py-2">Lot No</th>
                        <th className="whitespace-nowrap px-2.5 py-2">
                          Production Date
                        </th>
                        <th className="whitespace-nowrap px-2.5 py-2">
                          Expiry Date
                        </th>
                        <th className="px-2.5 py-2">Pallet No</th>
                        <th className="bg-primary/15 px-2.5 py-2 text-primary">
                          To Location
                        </th>
                        <th className="px-2.5 py-2">Status Lokasi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredLines.map((line, index) => {
                        const isChecked = checkedIds.has(line.palletId);
                        const locValue = locationMap[line.palletId] ?? "";
                        const trimmed = locValue.trim();
                        const parsed = trimmed ? parseLocationNo(trimmed) : null;

                        return (
                          <tr
                            key={line.palletId}
                            className={
                              isChecked
                                ? "bg-primary/5"
                                : index % 2 === 1
                                  ? "bg-muted/20"
                                  : "bg-card"
                            }
                          >
                            <td className="px-2 py-2 text-center font-mono text-2xs text-muted-foreground tabular-nums">
                              {index + 1}
                            </td>
                            <td className="px-2 py-2 text-center">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => handleToggleLine(line.palletId)}
                                aria-label={`Pilih pallet ${index + 1}`}
                                className="h-3.5 w-3.5 rounded"
                              />
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 font-mono text-muted-foreground">
                              {line.productNo}
                            </td>
                            <td className="max-w-[200px] truncate px-2.5 py-2 text-foreground">
                              {line.productName}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono font-semibold tabular-nums text-foreground">
                              {formatNumber(line.qty)}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 font-mono text-muted-foreground">
                              {line.lotNo || "—"}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 font-mono text-muted-foreground">
                              {line.productionDate || "—"}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 font-mono text-muted-foreground">
                              {line.expiryDate || "—"}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 font-mono text-muted-foreground">
                              {line.palletNo || "—"}
                            </td>
                            <td className="whitespace-nowrap bg-primary/8 px-2 py-1.5">
                              <input
                                type="text"
                                list={datalistId}
                                value={locValue}
                                onChange={(event) =>
                                  handleLocationChange(
                                    line.palletId,
                                    event.target.value,
                                  )
                                }
                                placeholder="Isi lokasi..."
                                aria-label={`To Location pallet ${index + 1}`}
                                className="h-7 w-32 rounded border border-primary/40 bg-card px-2 font-mono text-xs font-semibold text-primary uppercase outline-none placeholder:font-normal placeholder:normal-case placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
                              />
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2">
                              {!trimmed ? (
                                <span className="text-2xs text-muted-foreground">
                                  Belum diisi
                                </span>
                              ) : parsed ? (
                                <Badge variant="success">
                                  {getLocationTypeLabel(
                                    parsed.locationType,
                                    parsed.isDeep,
                                  )}
                                  {parsed.level ? ` L${parsed.level}` : ""}
                                </Badge>
                              ) : (
                                <Badge variant="warning">Kustom</Badge>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">
                Tidak ada baris pallet yang cocok dengan filter.
              </div>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
            >
              {error}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/30 px-5 py-3">
          <div className="text-xs text-muted-foreground tabular-nums">
            Terisi{" "}
            <strong className="text-foreground">
              {filledCount} / {scopedLines.length}
            </strong>{" "}
            pallet · Total{" "}
            <strong className="text-primary">
              {formatNumber(totalQty)} krt
            </strong>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Batal
            </Button>
            <Button type="button" size="sm" onClick={handleSubmit}>
              <Check className="h-3.5 w-3.5" />
              Simpan Lokasi Putaway
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
